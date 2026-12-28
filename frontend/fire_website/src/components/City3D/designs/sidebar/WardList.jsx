import { yearProperty } from '../../fires/firesLayer';
import { barStyle, striped } from './swatch';

/** Every ward's count for the chosen year, highest first: the text form of the map's colours. */
export default function WardList({ fires, nightMode, onOpen }) {
  const { wards, wardId, year } = fires;
  const count = (ward) => ward[yearProperty(year)];
  return (
    <ol className="sb-list" aria-label={`Wards, most ${year.forecast ? 'forecast' : 'observed'} dwelling fires first`}>
      {[...wards].sort((a, b) => count(b) - count(a) || a.ward_name.localeCompare(b.ward_name)).map((ward) => (
        <li key={ward.ward_id}>
          <button type="button" aria-current={ward.ward_id === wardId ? 'true' : undefined} onClick={() => onOpen(ward.ward_id)}>
            <span className={`sb-swatch${striped(year.forecast)}`} style={barStyle(count(ward), nightMode)} />
            <span className="sb-name">{ward.ward_name}</span>
            <span className="city-visually-hidden">, </span>
            <span className="sb-count">{count(ward)}</span>
            <span className="city-visually-hidden"> {year.forecast ? 'forecast' : 'observed'}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
