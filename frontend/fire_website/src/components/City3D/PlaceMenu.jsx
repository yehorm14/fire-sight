/**
 * The places the camera can fly to, a keyboard and touch equivalent of dragging the map. Those of `more` are in one list, which
 * goes back to its first line, so that the same city can be chosen again.
 */
export default function PlaceMenu({ places, more = [], disabled, onFly }) {
  return (
    <>
      <div className="city-places" role="group" aria-label="Fly to">
        {places.map((place) => (
          <button key={place.name} type="button" className="city-button" disabled={disabled} onClick={() => onFly(place)}>
            {place.name}
          </button>
        ))}
      </div>
      {more.length > 0 && (
        <div className="city-choice">
          <label htmlFor="city-more">More cities</label>
          <select id="city-more" value="" disabled={disabled} onChange={(event) => onFly(more.find(({ name }) => name === event.target.value))}>
            <option value="" disabled>Choose</option>
            {more.map(({ name }) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      )}
    </>
  );
}
