import { NATIONS } from './ukRisk';

const byName = (a, b) => a.name.localeCompare(b.name);

/** Every council of the UK by nation. The real select lies unseen over the name, as for the wards. Without a `code` none is chosen yet. */
export default function CouncilSelect({ councils, code, onSelect }) {
  const list = [...councils.values()].sort(byName);
  return (
    <div className="city-ward-name">
      <label className="city-visually-hidden" htmlFor="city-council">Council</label>
      <p aria-hidden="true">{code ? councils.get(code).name : 'The whole UK'}</p>
      <select id="city-council" value={code ?? ''} onChange={(event) => onSelect(event.target.value)}>
        {!code && <option value="" disabled>Choose a council</option>}
        {NATIONS.map(({ id, name }) => (
          <optgroup key={id} label={name}>
            {list.filter(({ nation }) => nation === id).map((council) => <option key={council.code} value={council.code}>{council.name}</option>)}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
