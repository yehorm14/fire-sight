import { wardBands, wardFill } from '../../Map/wardAppearance';
import { yearLabel } from './firesLayer';

export default function FiresLegend({ year, nightMode }) {
  return (
    <div className="city-card city-fires-legend">
      <strong>Dwelling fires per ward{year ? `, ${yearLabel(year)}` : ''}{year?.forecast ? ' (forecast, striped)' : ''}</strong>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((band) => (
          <li key={band.id}>
            <span className={`city-fires-swatch${year?.forecast ? ' city-fires-swatch-forecast' : ''}`} style={{ '--bar': wardFill(band, nightMode) }} />
            {band.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
