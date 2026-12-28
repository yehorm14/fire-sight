import { useContext } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';
import { Icon } from './icons';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);

/** The bars are the year control: the range input lies over them, one step to a bar. */
function Years({ fires }) {
  const { years, counts, index, year, scale } = fires;
  return (
    <div className="gb-years" style={{ '--years': years.length }}>
      <div className="gb-bars" aria-hidden="true">
        {years.map((item, at) => (
          <span key={item.year} className={`gb-year${item.forecast ? ' gb-striped' : ''}${at === index ? ' gb-year-on' : ''}`}>
            <span style={{ height: `${(counts[at] / scale) * 100}%` }} />
          </span>
        ))}
      </div>
      <input
        type="range"
        aria-label="Financial year"
        min={0}
        max={years.length - 1}
        value={index}
        aria-valuetext={`${yearLabel(year)}, ${counts[index]} dwelling fires, ${year.forecast ? 'forecast' : 'observed'}`}
        onChange={(event) => fires.select(Number(event.target.value))}
      />
      <p className="gb-small" aria-hidden="true"><span>{yearLabel(years[0]).replace('FY ', '')}</span><span>Forecast</span></p>
    </div>
  );
}

/** What the map's colours mean, with the chosen ward's step marked. The numbers stand on the colours. */
function Key({ year, band, nightMode }) {
  return (
    <div className="gb-key">
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((step) => (
          <li
            key={step.id} className={`gb-step-${step.id}${year.forecast ? ' gb-striped' : ''}${step.id === band.id ? ' gb-key-on' : ''}`}
            style={{ '--step': wardFill(step, nightMode) }}
          >
            <span>{step.label.replace(' or more', '')}{step.id === 'more' && <><span aria-hidden="true">+</span><span className="city-visually-hidden"> or more</span></>}</span>
            {step.id === band.id && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
      <p className="gb-small">Fires per ward{year.forecast && ', forecast'}</p>
    </div>
  );
}

export function ForecastNote({ year }) {
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  return year?.forecast
    ? <p>No uncertainty range is published for this forecast{issued ? ` (issued ${issued})` : ''}.</p>
    : null;
}

/** Number, ward, years and colour key, in one row: all that the first screen says about fires. */
export default function Fires({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts, playing, reducedMotion } = fires;
  if (!ward || !year) return <p className="gb-wait" role="status">Loading the city…</p>;
  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <div className="gb-row">
      <div className="gb-ward">
        <label htmlFor="city-ward">Ward</label>
        <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
          {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
        </select>
      </div>
      <p className="gb-now" data-testid="ward-figure">
        <strong>{counts[index]}</strong>{' '}
        <span className="gb-small">dwelling fires {year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year)}</span>
      </p>
      <button type="button" className="gb-play" aria-label={play} title={play} onClick={fires.togglePlay}>
        <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
      </button>
      <Years fires={fires} />
      <Key year={year} band={getForecastBand(counts[index])} nightMode={nightMode} />
    </div>
  );
}
