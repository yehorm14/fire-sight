import { useContext } from 'react';
import SourceLine from '../credits/SourceLine';
import { SourcesContext } from '../credits/useSources';
import { yearLabel } from './firesLayer';
import YearSlider from './YearSlider';
import './fires.css';

export default function FiresPanel({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  return (
    <section className="city-panel city-fires" aria-labelledby="city-fires-title">
      <h2 id="city-fires-title" className="city-visually-hidden">Dwelling fires by year</h2>
      {!ward || !year ? <p role="status">Loading the city…</p> : (
        <div className="city-fires-grid">
          <div className="city-fires-ward">
            <label htmlFor="city-ward">Ward</label>
            <select id="city-ward" className="city-button" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
              {[...wards].sort((a, b) => a.ward_name.localeCompare(b.ward_name)).map((item) => (
                <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>
              ))}
            </select>
            <p className="city-fires-figure" data-testid="ward-figure">
              <strong>{counts[index]}</strong> dwelling fires {year.forecast ? 'forecast for' : 'observed in'} {yearLabel(year)}
            </p>
            <p className="city-muted">
              {year.forecast ? `No uncertainty range is published for this forecast${issued ? ` (issued ${issued})` : ''}. ` : ''}Whole-ward count, not tied to any building.
            </p>
          </div>
          <YearSlider
            years={fires.years} counts={counts} scale={fires.scale} index={index} nightMode={nightMode}
            onChange={fires.select} playing={fires.playing} reducedMotion={fires.reducedMotion} onPlay={fires.togglePlay}
          />
        </div>
      )}
      <SourceLine id="fires" />
    </section>
  );
}
