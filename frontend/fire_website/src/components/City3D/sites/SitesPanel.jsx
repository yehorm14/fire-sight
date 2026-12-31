import LayerStatus from '../LayerStatus';
import { NearestList } from './SiteCard';
import { nearestSites } from './sites';

const LISTED = 5;

/** The switch for the signs. */
export function SitesToggle({ sites }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={sites.on} onChange={(event) => sites.setOn(event.target.checked)} />
      Fire stations and key sites
    </label>
  );
}

/** The fire stations nearest to the middle of the map, for NearestPlaces.jsx. */
export function StationsNearby({ sites, centre, onShow }) {
  return (
    <section aria-label="Fire stations">
      <h3>Fire stations</h3>
      <LayerStatus status={sites.status} loading="Loading the fire stations…" error="The fire stations could not load." onRetry={sites.retry}>
        <NearestList sites={nearestSites(sites.data, 'fire', centre, LISTED)} onShow={onShow} />
      </LayerStatus>
    </section>
  );
}
