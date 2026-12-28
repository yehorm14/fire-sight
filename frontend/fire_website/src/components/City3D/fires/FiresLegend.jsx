import { wardBands, wardFill } from '../../Map/wardAppearance';
import { yearLabel } from './firesLayer';

/** The key to what is always on the map. On it on a wide screen, under it on a small one (`below`). */
export default function FiresLegend({ year, nightMode, below = false }) {
  return (
    <div className={`city-fires-legend${below ? ' city-fires-legend-below' : ' city-card'}`}>
      <strong>Dwelling fires per ward{year ? `, ${yearLabel(year)}` : ''}{year?.forecast ? ' (forecast, striped)' : ''}</strong>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((band) => (
          <li key={band.id}>
            <span className={`city-fires-swatch${year?.forecast ? ' city-fires-swatch-forecast' : ''}`} style={{ '--bar': wardFill(band, nightMode) }} />
            {band.label}
          </li>
        ))}
      </ul>
      <p className="city-contour-key">Height lines 10 m apart, bold every 50 m</p>
    </div>
  );
}
