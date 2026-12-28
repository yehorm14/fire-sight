import { getForecastBand } from '../../../forecastBands';
import WardSelect from '../../glass/WardSelect';
import FiresLegend from './FiresLegend';
import { yearLabel } from './firesLayer';

/** The chosen ward, its number for the chosen year, and the key to the map's colours. */
export default function WardFigure({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts } = fires;
  if (!ward || !year) return <p className="city-wait" role="status">Loading the city…</p>;
  return (
    <div className="city-facts">
      <WardSelect wards={wards} wardId={wardId} onSelectWard={onSelectWard} />
      <p className="city-figure" data-testid="ward-figure">
        <strong>{counts[index]}</strong>{' '}
        <span>dwelling fires <br />{year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year)}</span>
      </p>
      <FiresLegend year={year} band={getForecastBand(counts[index])} nightMode={nightMode} />
    </div>
  );
}
