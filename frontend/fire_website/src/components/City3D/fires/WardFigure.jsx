import { Fragment } from 'react';
import { getForecastBand } from '../../../forecastBands';
import FiresLegend from './FiresLegend';
import { yearLabel } from './firesLayer';
import './fires.css';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);

/** The name breaks after its slashes, which a select cannot do: the real select lies unseen over the text. */
function WardSelect({ fires, onSelectWard }) {
  const { wards, wardId, ward } = fires;
  return (
    <div className="city-ward-name">
      <label className="city-visually-hidden" htmlFor="city-ward">Ward</label>
      <p aria-hidden="true">
        {ward.ward_name.split('/').map((part, at) => <Fragment key={part}>{at > 0 && <>/<wbr /></>}{part}</Fragment>)}
      </p>
      <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
        {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
      </select>
    </div>
  );
}

/** The chosen ward, its number for the chosen year, and the key to the map's colours. */
export default function WardFigure({ fires, nightMode, onSelectWard }) {
  const { ward, year, index, counts } = fires;
  if (!ward || !year) return <p className="city-wait" role="status">Loading the city…</p>;
  return (
    <div className="city-facts">
      <WardSelect fires={fires} onSelectWard={onSelectWard} />
      <p className="city-figure" data-testid="ward-figure">
        <strong>{counts[index]}</strong>{' '}
        <span>dwelling fires <br />{year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year)}</span>
      </p>
      <FiresLegend year={year} band={getForecastBand(counts[index])} nightMode={nightMode} />
    </div>
  );
}
