import { councilYears, firesIn, furthestOff, number } from './record';

function Ranges({ years, chosen }) {
  const ends = years.flatMap(({ low, high, fires }) => [low, high, fires]);
  const least = Math.min(...ends);
  const span = Math.max(...ends) - least || 1;
  const width = (value) => `${(value / span) * 92}%`;
  const at = (value) => `${4 + ((value - least) / span) * 92}%`;
  return (
    <table className="record-ranges">
      <thead><tr><th scope="col">Year</th><th scope="col">Forecast</th><th scope="col" className="record-likely">Likely</th><th scope="col" className="record-picture"><span className="record-hidden">Picture</span></th><th scope="col">Happened</th></tr></thead>
      <tbody>
        {years.map(({ year, forecast, low, high, fires, inside }) => (
          <tr key={year} className={year === chosen ? 'record-chosen' : undefined}>
            <th scope="row">{year}</th>
            <td>{number(Math.round(forecast))}</td>
            <td className="record-likely">{number(low)} to {number(high)}</td>
            <td className="record-picture" aria-hidden="true">
              <span className="record-track">
                <span style={{ left: at(low), width: width(high - low) }} />
                <b style={{ left: at(forecast) }} />
                <i className={inside ? undefined : 'record-outside'} style={{ left: at(fires) }} />
              </span>
            </td>
            <td><strong>{number(fires)}</strong>{!inside && <small>{fires > high ? 'above' : 'below'} the range</small>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One council: five years of forecasts with their likely range, and the fires that came. */
export default function CouncilRecord({ data, kind, at, council, onChoose }) {
  const what = firesIn(data.nation, kind);
  const years = councilYears(data, council, kind);
  const year = years[at];
  const names = [...data.councils].sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
  return (
    <section aria-labelledby="record-council">
      <h2 id="record-council">Look up a council</h2>
      <label className="record-select">
        Council
        <select value={council.code} onChange={(event) => onChoose(event.target.value)}>
          {names.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <p className="record-say" role="status">
        <b>{council.name}, {year.year}:</b> {number(Math.round(year.forecast))} {what} forecast, {number(year.fires)} happened.{' '}
        That is {year.inside ? 'inside' : year.fires > year.high ? 'above' : 'below'} the likely range of {number(year.low)} to {number(year.high)}.
        {council.areas >= 10 && year.fires > 0 && (
          <> The {number(council.top_areas)} areas ranked highest here, of {number(council.areas)}, had {number(year.topFires)} of the {number(year.fires)}.</>
        )}
      </p>
      <Ranges years={years} chosen={year.year} />
      <ul className="record-key" aria-hidden="true">
        <li><i className="record-key-range" />likely range</li>
        <li><i className="record-key-line record-key-upright" />forecast</li>
        <li><i className="record-key-dot" />happened</li>
        <li><i className="record-key-dot record-outside" />happened, outside the range</li>
      </ul>
      <p className="record-alone"><a href={`/?place=${council.code}`}>See {council.name} on the map</a></p>
      <h3>Furthest off in {year.year}</h3>
      <p>The councils where the forecast of {what} missed by most for their size. Press one to see its years.</p>
      <ul className="record-misses">
        {furthestOff(data, kind, at).map((miss) => (
          <li key={miss.code}>
            <button type="button" aria-current={miss.code === council.code ? 'true' : undefined} onClick={() => onChoose(miss.code)}>
              <b>{miss.name}</b><span>{number(Math.round(miss.forecast))} forecast, {number(miss.fires)} happened</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
