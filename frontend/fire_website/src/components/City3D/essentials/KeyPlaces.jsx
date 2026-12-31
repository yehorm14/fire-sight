const KINDS = [['essentials', 'Care homes, schools and other places'], ['water', 'Hydrants and open water']];

/**
 * One switch in the menu for what stands at a place: the essential places of useEssentials.js and the water of
 * useWater.js. Once it is on, a filter of two lets one kind be pressed away. A link of before with one kind shows that kind.
 */
export function KeyPlacesToggle({ essentials, water }) {
  const kinds = { essentials, water };
  const on = essentials.on || water.on;
  return (
    <div>
      <label className="city-toggle">
        <input
          type="checkbox" checked={on}
          onChange={(event) => KINDS.forEach(([id]) => kinds[id].setOn(event.target.checked))}
        />
        Key places and water
      </label>
      {on && (
        <div className="city-choices city-key-places" role="group" aria-label="Which key places">
          {KINDS.map(([id, name]) => (
            <button key={id} type="button" className="city-button" aria-pressed={kinds[id].on} onClick={() => kinds[id].setOn(!kinds[id].on)}>
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
