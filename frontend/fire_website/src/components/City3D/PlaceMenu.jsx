/** The places the camera can fly to, a keyboard and touch equivalent of dragging the map. */
export default function PlaceMenu({ places, disabled, onFly }) {
  return (
    <div className="city-places" role="group" aria-label="Fly to">
      {places.map((place) => (
        <button key={place.name} type="button" className="city-button" disabled={disabled} onClick={() => onFly(place)}>
          {place.name}
        </button>
      ))}
    </div>
  );
}
