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
  const label = (item) => yearLabel(item).replace('FY ', '');
  return (
    <div className="ts-years" style={{ '--years': years.length }}>
      <div className="ts-bars" aria-hidden="true">
        {years.map((item, at) => (
          <span key={item.year} className={`ts-bar${item.forecast ? ' ts-striped' : ''}${at === index ? ' ts-bar-on' : ''}`}>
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
      <p className="ts-ends" aria-hidden="true"><span>{label(years[0])}</span><span>Forecast</span></p>
    </div>
  );
}

/** What the map's colours mean, with the chosen ward's step marked. */
function Key({ year, band, nightMode }) {
  return (
    <div className="ts-key">
      <p>{year.forecast ? 'Forecast' : 'Fires'} per ward</p>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((step) => (
          <li key={step.id} className={step.id === band.id ? 'ts-key-on' : undefined}>
            <span className={year.forecast ? 'ts-striped' : undefined} style={{ '--bar': wardFill(step, nightMode) }} />
            <span className="city-visually-hidden">{step.label}</span>
            <span aria-hidden="true">{step.label.replace(' or more', '+')}</span>
            {step.id === band.id && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ward, number, colour key and years: one tile each, and all that the first screen says about fires. */
export default function Fires({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts, playing, reducedMotion } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  if (!ward || !year) return <p className="ts-wait" role="status">Loading the city…</p>;
  const band = getForecastBand(counts[index]);
  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <>
      {/* The whole tile is the menu of wards: the select lies unseen over the name, which can then take two lines. */}
      <div className="ts-ward">
        <label htmlFor="city-ward">Ward</label>
        <p aria-hidden="true">{ward.ward_name.split('/').map((part, at) => <span key={part}>{at > 0 && <>/<wbr /></>}{part}</span>)}</p>
        <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
          {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
        </select>
      </div>
      <p className="ts-number" data-testid="ward-figure">
        <strong className={counts[index] > 99 ? 'ts-long' : undefined}>{counts[index]}</strong>{' '}
        <span>dwelling fires</span>{' '}
        <span>{year.forecast ? <b>forecast</b> : 'observed'} {yearLabel(year).replace('FY ', '')}</span>
      </p>
      <Key year={year} band={band} nightMode={nightMode} />
      <div className="ts-time">
        <button type="button" className="ts-round" aria-label={play} title={play} onClick={fires.togglePlay}>
          <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
        </button>
        <Years fires={fires} />
        {year.forecast && (
          <p className="ts-small">No uncertainty range is published{issued && ` (issued ${issued})`}.</p>
        )}
      </div>
    </>
  );
}
