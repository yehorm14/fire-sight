import { useRef } from 'react';

/**
 * The places the camera can fly to, a keyboard and touch equivalent of dragging the map.
 * On a small screen they sit in a menu, so that they do not cover the map until asked for.
 */
export default function PlaceMenu({ places, disabled, compact, onFly }) {
  const menu = useRef(null);

  function choose(place) {
    onFly(place);
    if (menu.current?.open) {
      menu.current.open = false;
      menu.current.querySelector('summary').focus();
    }
  }

  const buttons = (
    <div className="city-places" role="group" aria-label="Fly to">
      {places.map((place) => (
        <button key={place.name} type="button" className="city-button" disabled={disabled} onClick={() => choose(place)}>
          {place.name}
        </button>
      ))}
    </div>
  );
  if (!compact) return buttons;
  return (
    <details
      ref={menu}
      className="city-places-menu"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menu.current.open) return;
        event.stopPropagation();
        menu.current.open = false;
        menu.current.querySelector('summary').focus();
      }}
    >
      <summary className="city-button">Fly to a place</summary>
      {buttons}
    </details>
  );
}
