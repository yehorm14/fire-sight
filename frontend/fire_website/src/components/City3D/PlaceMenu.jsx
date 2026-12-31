import Choice from './Choice';
import { PLACES_ELSEWHERE } from './places';

/** Two rows. Every city of the UK that the map knows would push all else in the menu out of sight. */
const MOST_BUTTONS = 6;
const CITIES = PLACES_ELSEWHERE.slice(1).sort((a, b) => a.name.localeCompare(b.name));

/** The places the camera can fly to, a keyboard and touch equivalent of dragging the map: the first as buttons, and every city in a list. */
export default function PlaceMenu({ places, disabled, onFly }) {
  return (
    <div>
      <div className="city-places" role="group" aria-label="Fly to">
        {places.slice(0, MOST_BUTTONS).map((place) => (
          <button key={place.name} type="button" className="city-button" disabled={disabled} onClick={() => onFly(place)}>
            {place.name}
          </button>
        ))}
      </div>
      <Choice id="city-all-cities" label="All cities" value="" disabled={disabled} onChange={(name) => onFly(CITIES.find((city) => city.name === name))}>
        <option value="" disabled>Choose a city</option>
        {CITIES.map(({ name }) => <option key={name} value={name}>{name}</option>)}
      </Choice>
    </div>
  );
}
