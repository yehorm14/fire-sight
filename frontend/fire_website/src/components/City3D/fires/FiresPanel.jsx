import { useContext } from 'react';
import { getForecastBand } from '../../../forecastBands';
import { wardFill } from '../../Map/wardAppearance';
import { SourcesContext } from '../credits/useSources';
import { yearLabel } from './firesLayer';
import YearSlider from './YearSlider';
import './fires.css';

// The two palest steps take dark text, the two darkest white. All four pairs pass 4.5 to 1, day and night.
const DARK_BANDS = new Set(['middle', 'more']);

export default function FiresPanel({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  if (!ward || !year) {
    return (
      <section className="city-panel city-fires" aria-labelledby="city-fires-title">
        <h2 id="city-fires-title" className="city-visually-hidden">Dwelling fires by year</h2>
        <p role="status">Loading the city…</p>
      </section>
    );
  }
  const band = getForecastBand(counts[index]);
  return (
    <section className="city-panel city-fires" aria-labelledby="city-fires-title">
      <h2 id="city-fires-title" className="city-visually-hidden">Dwelling fires by year</h2>
      <div className="city-fires-ward">
        <label htmlFor="city-ward">Ward</label>
        <select id="city-ward" className="city-button" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
          {[...wards].sort((a, b) => a.ward_name.localeCompare(b.ward_name)).map((item) => (
            <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>
          ))}
        </select>
      </div>
      {/* In the ward's own colour on the map, so that the number and the map read as one. */}
      <p
        className={`city-fires-figure${DARK_BANDS.has(band.id) ? ' city-fires-figure-dark' : ''}`}
        style={{ '--bar': wardFill(band, nightMode) }}
        data-testid="ward-figure"
      >
        <strong>{counts[index]}</strong> dwelling fires {year.forecast ? 'forecast for' : 'observed in'} {yearLabel(year)}
      </p>
      <YearSlider
        years={fires.years} counts={counts} scale={fires.scale} index={index} nightMode={nightMode}
        onChange={fires.select} playing={fires.playing} reducedMotion={fires.reducedMotion} onPlay={fires.togglePlay}
      />
      {year.forecast && (
        <p className="city-muted">No uncertainty range is published for this forecast{issued ? ` (issued ${issued})` : ''}.</p>
      )}
    </section>
  );
}
