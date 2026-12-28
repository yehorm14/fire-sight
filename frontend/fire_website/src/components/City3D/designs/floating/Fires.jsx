import { useContext } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';
import { Icon } from './icons';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);

/** The bars are the year control: the range input lies over them, one step to a bar. */
function Years({ fires, color }) {
  const { years, counts, index, year, scale } = fires;
  const label = (item) => yearLabel(item).replace('FY ', '');
  return (
    <div className="fl-years" style={{ '--years': years.length, '--bar': color }}>
      <div className="fl-bars" aria-hidden="true">
        {years.map((item, at) => (
          <span key={item.year} className={`fl-bar${item.forecast ? ' fl-striped' : ''}${at === index ? ' fl-bar-on' : ''}`}>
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
      <p className="fl-ends" aria-hidden="true"><span>{label(years[0])}</span><span>Forecast</span></p>
    </div>
  );
}

/** What the map's colours mean, with the chosen ward's step marked. */
function Key({ year, band, nightMode }) {
  return (
    <div className="fl-key">
      <p>Fires per ward{year.forecast && ', forecast (striped)'}</p>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((step) => (
          <li key={step.id} className={step.id === band.id ? 'fl-key-on' : undefined}>
            <span className={year.forecast ? 'fl-striped' : undefined} style={{ '--bar': wardFill(step, nightMode) }} />
            {step.label}
            {step.id === band.id && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ward, number, years and colour key: all that the first screen says about fires. */
export default function Fires({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts, playing, reducedMotion } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  if (!ward || !year) return <p className="fl-wait" role="status">Loading the city…</p>;
  const band = getForecastBand(counts[index]);
  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <>
      <div className="fl-ward">
        <label htmlFor="city-ward">Ward</label>
        <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
          {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
        </select>
      </div>
      <div className="fl-now">
        <p data-testid="ward-figure">
          <strong>{counts[index]}</strong>{' '}
          <span>dwelling fires <span>{year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year)}</span></span>
        </p>
        <button type="button" className="fl-round" aria-label={play} title={play} onClick={fires.togglePlay}>
          <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
        </button>
      </div>
      <Years fires={fires} color={wardFill(band, nightMode)} />
      {year.forecast && (
        <p className="fl-small">No uncertainty range is published for this forecast{issued ? ` (issued ${issued})` : ''}.</p>
      )}
      <Key year={year} band={band} nightMode={nightMode} />
    </>
  );
}
