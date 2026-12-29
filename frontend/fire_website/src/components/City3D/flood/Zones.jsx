import './flood.css';

export function ZonesToggle({ zones }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={zones.on} onChange={(event) => zones.setOn(event.target.checked)} />
      Flood zones (England and Wales)
    </label>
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
          <p><Swatch color={zones.colors[0]} /><span><b>Flood zone 3:</b> a chance of 1 in 100 a year or more (from the sea, 1 in 200)</span></p>
          <p><Swatch color={zones.colors[1]} /><span><b>Zone 2:</b> less, down to 1 in 1,000</span></p>
          <p className="city-muted">
            {zones.words}. Made for planning, not for telling whether a single property is at risk. {zones.credit}
          </p>
        </>
      )}
    </div>
  );
}
