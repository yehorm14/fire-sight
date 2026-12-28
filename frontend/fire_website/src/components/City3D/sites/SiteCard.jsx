import PickCard from '../PickCard';
import { distanceLabel, kindLabel, nearestSites } from './sites';

/** A sign that was pressed. For a fire station, also the ones around it, which would come to help. */
export default function SiteCard({ site, at, sites, onClose, onFly }) {
  const others = site.kind === 'fire' ? nearestSites(sites.data, 'fire', at, 4).slice(1) : [];
  return (
    <PickCard title={site.name} onClose={onClose}>
      <p>{site.kind === 'power' ? `${site.fuel} power station, ${site.mw.toLocaleString('en-GB')} MW` : site.name === kindLabel(site.kind) ? 'Its name is not on the open map.' : kindLabel(site.kind)}</p>
      {others.length > 0 && (
        <>
          <p>Next nearest, in a straight line:</p>
          <ul className="city-nearest">
            {others.map((other) => (
              <li key={other.at.join()}>
                <button type="button" onClick={() => onFly(other)}>{other.name}</button>
                <span>{distanceLabel(other.metres)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="city-muted">From OpenStreetMap and Overture Maps, not from the {site.kind === 'fire' ? 'fire service' : 'operator'}, so it can be out of date.</p>
    </PickCard>
  );
}
