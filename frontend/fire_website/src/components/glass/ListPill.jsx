/**
 * A short list as a small pill: a choice on the card of a phone, which has no room for a row of buttons. `options` are
 * { id, label }. The pill is as wide as the choice made, with the real list unseen over it, as for the wards.
 */
export default function ListPill({ label, value, options, onChoose }) {
  return (
    <label className="city-list-pill">
      <span className="city-visually-hidden">{label}</span>
      <span className="city-list-face" aria-hidden="true">{options.find(({ id }) => id === value)?.label}</span>
      <select value={value} onChange={(event) => onChoose(event.target.value)}>
        {options.map(({ id, label: name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}
