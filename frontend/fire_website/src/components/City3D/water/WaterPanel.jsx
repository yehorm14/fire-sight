import { useMemo } from 'react';
import LayerStatus from '../LayerStatus';
import { NearestList } from '../sites/SiteCard';
import { nearestHydrants, nearestWaters } from './water';

const LISTED = 5;

export function WaterToggle({ water }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={water.on} onChange={(event) => water.setOn(event.target.checked)} />
      Hydrants and open water (Scotland)
    </label>
  );
}

/** The water nearest to the middle of the map: what the layer shows, for those who don't use the map. */
export function NearestWater({ water, centre, onShow }) {
  const waters = useMemo(() => nearestWaters(water.access, centre, LISTED), [water.access, centre]);
  const hydrants = useMemo(() => nearestHydrants(water.hydrants, centre, LISTED), [water.hydrants, centre]);
  return (
    <details>
      <summary>Nearest water for fire crews</summary>
      <LayerStatus status={water.accessStatus} loading="Loading the open water…" error="The open water could not load." onRetry={water.retryAccess}>
        {waters.length > 0 ? (
          <>
            <p>Open water that a road or track reaches, in a straight line from the middle of the map:</p>
            <NearestList sites={waters} onShow={onShow} />
          </>
        ) : <p>None within 25 km of the middle of the map. This layer covers Scotland only.</p>}
      </LayerStatus>
      <LayerStatus status={water.hydrantStatus} loading="Loading the hydrants…" error="The hydrants could not load." onRetry={water.retryHydrants}>
        {hydrants.length > 0 ? (
          <>
            <p>Hydrants that volunteers have mapped:</p>
            <NearestList sites={hydrants} onShow={onShow} />
          </>
        ) : <p>No hydrant within 2 km is on the open map. That does not mean that there is none.</p>}
      </LayerStatus>
      <p className="city-muted">
        Dots mark where a road comes within 50 m of the shore: solid for a public road, hollow for a track or private road.
        A block of water is as tall as the water is deep on average. For planning only.
      </p>
    </details>
  );
}
