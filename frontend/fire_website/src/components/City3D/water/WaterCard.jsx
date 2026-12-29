import PickCard from '../PickCard';
import { NearestList } from '../sites/SiteCard';
import { areaLabel, reachesOf, volumeLabel, waterName } from './water';

const LISTED = 2;
const number = (value) => value.toLocaleString('en-GB');
const WHERE_FROM = {
  storage: 'Published figure for the reservoir when full.',
  survey: 'Measured in the loch survey of 1897 to 1909.',
};

function Amount({ water }) {
  if (!water.volume) {
    return <p>{areaLabel(water.area)}. Its depth is not known: each metre of it would hold {number(water.area)} m³.</p>;
  }
  return (
    <>
      <p><strong>Holds {volumeLabel(water)}</strong>, {number(water.depth)} m deep on average over {areaLabel(water.area)}.</p>
      <p>
        {WHERE_FROM[water.how] ?? <>Estimate from its size and the land around it. Likely between {volumeLabel({ volume: water.low })} and {volumeLabel({ volume: water.high })}.</>}
      </p>
    </>
  );
}

/** A loch, reservoir or pond that was pressed. */
export default function WaterCard({ water, access, onClose, onShow }) {
  const places = reachesOf(access, water.id, water.at, LISTED);
  return (
    <PickCard title={waterName(water)} onClose={onClose}>
      <Amount water={water} />
      {water.dries && <p>It can dry up.</p>}
      {places.length > 0 && (
        <>
          <p>A road comes within 50 m of the shore, this far from here:</p>
          <NearestList sites={places} onShow={onShow} />
        </>
      )}
      {water.track !== undefined && places.length === 0 && <p>A road or track comes within 50 m of the shore. Move the map to it to see where.</p>}
      {water.track === undefined && <p>No mapped road or track comes within 50 m of the shore.</p>}
      {water.coast && <p>It lies close to sea level, so it may be salt or tidal.</p>}
      <p className="city-muted">For planning only. Gates, banks and depth at the edge are not known.</p>
    </PickCard>
  );
}

const TYPES = { underground: 'Underground', pillar: 'Pillar', wall: 'Wall', pipe: 'Pipe' };

export function HydrantCard({ hydrant, onClose }) {
  const seen = hydrant.surveyed ? `Last checked by a volunteer: ${hydrant.surveyed}.` : hydrant.edited && `Last edited on the open map: ${hydrant.edited}.`;
  return (
    <PickCard title={TYPES[hydrant.type] ? `${TYPES[hydrant.type]} hydrant` : 'Hydrant'} onClose={onClose}>
      {seen && <p>{seen}</p>}
      <p className="city-muted">Put on OpenStreetMap by volunteers. Nobody has confirmed that it works, and most hydrants are not on the map.</p>
    </PickCard>
  );
}
