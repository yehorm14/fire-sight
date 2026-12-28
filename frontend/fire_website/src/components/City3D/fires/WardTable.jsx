import { Fragment } from 'react';
import { yearLabel, yearProperty } from './firesLayer';

// Lets a long name wrap after each slash, so that the table fits a 320 px screen.
const wrappable = (name) => name.split('/').map((part, i) => <Fragment key={part}>{i > 0 && <>/<wbr /></>}{part}</Fragment>);

/** The text form of the ward colours: every ward's count for the chosen year. */
export default function WardTable({ wards, year, wardId, onSelect }) {
  const status = year.forecast ? 'Forecast' : 'Observed';
  return (
    <details className="city-fires-table">
      <summary>All {wards.length} wards as a table</summary>
      <div className="city-fires-table-scroll">
        <table>
          <caption>Dwelling fires by ward, {yearLabel(year)} ({status.toLowerCase()}). Choose a ward to select it.</caption>
          <thead>
            <tr>
              <th scope="col">Ward</th>
              <th scope="col">Dwelling fires</th>
              <th scope="col">Observed or forecast</th>
            </tr>
          </thead>
          <tbody>
            {[...wards].sort((a, b) => a.ward_name.localeCompare(b.ward_name)).map((ward) => (
              <tr key={ward.ward_id}>
                <th scope="row">
                  <button type="button" aria-current={ward.ward_id === wardId ? 'true' : undefined} onClick={() => onSelect(ward.ward_id)}>
                    {wrappable(ward.ward_name)}
                  </button>
                </th>
                <td>{ward[yearProperty(year)]}</td>
                <td>{status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
