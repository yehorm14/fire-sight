import { useId } from 'react';
import './flood.css';

export function ZonesToggle({ zones }) {
  const note = useId();
  const more = zones.on && zones.zones;
  return (
    <>
      <label className="city-toggle">
        <input type="checkbox" checked={zones.on} aria-describedby={more ? note : undefined} onChange={(event) => zones.setOn(event.target.checked)} />
        Flood zones (England and Wales)
      </label>
      {more && <p id={note} className="city-muted">The chance of a flood from a river. From the sea, zone 3 starts at 1 in 200 a year. {more.words}.</p>}
    </>
  );
}

function Swatch({ color }) {
  return <span className="city-flood-swatch" style={{ background: color }} aria-hidden="true" />;
}

/** What the blue means where the map is now, or why there is none. */
export function ZonesKey({ zones: { zones, near } }) {
  return (
    <div className="city-flood-key" role="group" aria-label="Flood zones key">
      {!zones && <p>The flood zones map covers England and Wales only.</p>}
      {zones && !near && <p>Zoom in to see the flood zones.</p>}
      {zones && near && (
        <>
          <p><Swatch color={zones.colors[0]} /><span><b>Flood zone 3:</b> 1 in 100 a year or more</span></p>
          <p><Swatch color={zones.colors[1]} /><span><b>Zone 2:</b> down to 1 in 1,000</span></p>
          <p className="city-muted">For planning, not for judging a single home. {zones.credit}</p>
        </>
      )}
    </div>
  );
}
