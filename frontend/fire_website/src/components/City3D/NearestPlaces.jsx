import { EssentialsNearby } from './essentials/EssentialsPanel';
import { StationsNearby } from './sites/SitesPanel';
import { WaterNearby } from './water/WaterPanel';

/** What the layers that are on have nearest to the middle of the map, in one list: also for those who don't use the map. */
export default function NearestPlaces({ sites, water, essentials, centre, onShowSite, onShowWater, onShowEssential }) {
  if (!sites.on && !water.on && !essentials.on) return null;
  const more = [!sites.on && 'fire stations', !water.on && 'hydrants and open water', !essentials.on && 'care homes, schools and other key places'].filter(Boolean);
  return (
    <details>
      <summary>Nearest to here</summary>
      <p>In a straight line from the middle of the map.</p>
      {sites.on && <StationsNearby sites={sites} centre={centre} onShow={onShowSite} />}
      {water.on && <WaterNearby water={water} centre={centre} onShow={onShowWater} />}
      {essentials.on && <EssentialsNearby essentials={essentials} centre={centre} onShow={onShowEssential} />}
      {more.length > 0 && <p className="city-muted">Switch on {more.join(', or ')} above to list them here too.</p>}
    </details>
  );
}
