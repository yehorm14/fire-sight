import { getForecastBand } from '../../../forecastBands';
import { wardFill } from '../../Map/wardAppearance';
import { yearLabel, yearProperty } from './firesLayer';

/** Every ward's count for the chosen year, highest first: the ward menu already lists them by name. */
export default function WardTable({ fires, nightMode, onSelect }) {
  const { wards, wardId, year } = fires;
  const count = (ward) => ward[yearProperty(year)];
  return (
    <details>
      <summary>All {wards.length} wards</summary>
      <table className="city-wards">
        <caption>Dwelling fires {year.forecast ? 'forecast for' : 'observed in'} {yearLabel(year)}</caption>
        <thead className="city-visually-hidden">
          <tr><th scope="col">Ward</th><th scope="col">Dwelling fires</th></tr>
        </thead>
        <tbody>
          {[...wards].sort((a, b) => count(b) - count(a) || a.ward_name.localeCompare(b.ward_name)).map((ward) => (
            <tr key={ward.ward_id}>
              <th scope="row">
                <button type="button" aria-current={ward.ward_id === wardId ? 'true' : undefined} onClick={() => onSelect(ward.ward_id)}>
                  <span
                    className={`city-dot${year.forecast ? ' city-striped' : ''}`}
                    style={{ '--bar': wardFill(getForecastBand(count(ward)), nightMode) }}
                  />
                  {ward.ward_name}
                </button>
              </th>
              <td>{count(ward)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
