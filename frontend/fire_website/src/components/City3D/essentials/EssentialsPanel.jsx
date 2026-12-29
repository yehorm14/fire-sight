import LayerStatus from '../LayerStatus';
import { NearestList } from '../sites/SiteCard';
import { KINDS, nearestOf } from './essentials';

const LISTED = 3;

export function EssentialsToggle({ essentials }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={essentials.on} onChange={(event) => essentials.setOn(event.target.checked)} />
      Care homes, schools and other key places
    </label>
  );
}

/** The places nearest to the middle of the map: what the layer shows, for those who don't use the map. */
export function NearestEssentials({ essentials, centre, onShow }) {
  return (
    <details>
      <summary>Nearest care homes, schools and more</summary>
      <LayerStatus status={essentials.status} loading="Loading the places…" error="The care homes, schools and other places could not load." onRetry={essentials.retry}>
        <p>In a straight line from the middle of the map. The signs show from close by.</p>
        {KINDS.map(({ id, many }) => {
          const places = nearestOf(essentials.data, id, centre, LISTED);
          return (
            <section key={id} aria-label={many}>
              <h3>{many}</h3>
              {places.length > 0 ? <NearestList sites={places} onShow={onShow && ((place) => onShow({ ...place, kind: id }))} /> : <p>None listed within 15 km.</p>}
            </section>
          );
        })}
      </LayerStatus>
      <p className="city-muted">Some places are missing, care homes outside England most of all. A sign says that a place is there, and nothing about its risk.</p>
    </details>
  );
}
