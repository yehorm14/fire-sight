import PickCard from '../PickCard';
import { NearestList } from '../sites/SiteCard';
import { nearestSites } from '../sites/sites';
import { describe } from './essentials';

const FROM_OPEN_MAPS = 'From open maps, so it may have moved or closed.';
const NOTES = {
  care: 'From the food hygiene register or open maps. It may have closed or changed its name, and some care homes are missing.',
  ambulance: FROM_OPEN_MAPS,
  fuel: 'As its owner listed it in the government\'s fuel price scheme.',
  battery: 'From the national planning database, October 2026.',
};

/** A care home, school, ambulance station, fuel station or battery site that was pressed. */
export default function EssentialCard({ place, sites, onClose, onShow }) {
  const stations = nearestSites(sites.data, 'fire', place.at);
  return (
    <PickCard title={place.name} onClose={onClose}>
      <p>{describe(place)}</p>
      {stations.length > 0 && (
        <>
          <p>Nearest fire station, in a straight line:</p>
          <NearestList sites={stations} onShow={onShow} />
        </>
      )}
      <p className="city-muted">{NOTES[place.kind] ?? (place.type ? 'From the Scottish Government\'s list of publicly funded schools.' : FROM_OPEN_MAPS)}</p>
    </PickCard>
  );
}
