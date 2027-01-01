import { useId } from 'react';
import './flood.css';

export function ZonesToggle({ zones }) {
  const note = useId();
  const more = zones.on && zones.zones;
  return (
    <>
      <label className="city-toggle">
        <input type="checkbox" checked={zones.on} aria-describedby={more ? note : undefined} onChange={(event) => zones.setOn(event.target.checked)} />
        Flood zones (Great Britain)
      </label>
      {more && <p id={note} className="city-muted">{more.about} {more.words}.</p>}
    </>
  );
}

function Swatch({ color }) {
  return <span className="city-flood-swatch" style={{ background: color }} aria-hidden="true" />;
}

/** What the blue means where the map is now, or why there is none. */
export function ZonesKey({ zones: { zones, near, nation } }) {
  const uncovered = nation === 'northern_ireland';
  return (
    <div className="city-flood-key" role="group" aria-label="Flood zones key">
      {uncovered && <p>The flood zones map does not cover Northern Ireland.</p>}
      {!uncovered && !near && <p>Zoom in to see the flood zones.</p>}
      {!uncovered && near && !zones && <p>No flood zones are known here: the middle of the map is at sea or abroad.</p>}
      {zones && near && (
        <>
          {zones.steps.map(([name, chance], i) => <p key={name}><Swatch color={zones.colors[i]} /><span><b>{name}</b> {chance}</span></p>)}
          <p className="city-muted">For planning, not for judging a single home. {zones.credit}</p>
        </>
      )}
    </div>
  );
}
