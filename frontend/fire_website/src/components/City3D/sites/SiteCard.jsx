import PickCard from '../PickCard';
import './sites.css';
import { distanceLabel, kindLabel, nearestSites } from './sites';

const ENGINES = ['No fire engine of its own', '1 fire engine', '2 fire engines', '3 fire engines'];
const CREWS = { 'full-time': 'crew at the station day and night', 'on-call': 'crew comes from home or work when called', volunteer: 'volunteer crew' };

function describe({ kind, name, fuel, mw, crew, engines }) {
  if (kind === 'power') return `${fuel} power station, ${mw.toLocaleString('en-GB')} MW`;
  if (crew) return `${ENGINES[engines] ?? `${engines} fire engines`}, ${CREWS[crew]}.`;
  return name.toLowerCase() === kindLabel(kind).toLowerCase() ? 'Its name is not on the open map.' : kindLabel(kind);
}

/** A sign that was pressed. For a fire station, also the ones around it, which would come to help. */
export default function SiteCard({ site, sites, onClose, onShow }) {
  const others = site.kind === 'fire' ? nearestSites(sites.data, 'fire', site.at, 4).slice(1) : [];
  return (
    <PickCard title={site.name} onClose={onClose}>
      <p>{describe(site)}</p>
      {others.length > 0 && (
        <>
          <p>Next nearest, in a straight line:</p>
          <NearestList sites={others} onShow={onShow} />
        </>
      )}
      {site.crew && <p className="city-muted">As the Scottish Fire and Rescue Service listed it in March 2026.</p>}
    </PickCard>
  );
}

/** `what` says what a place is, in a list of more than one kind. */
export function NearestList({ sites, onShow }) {
  return (
    <ul className="city-nearest">
      {sites.map((site) => (
        <li key={`${site.name} ${site.at}`}>
          <div>
            <button type="button" className="city-link" disabled={!onShow} onClick={() => onShow(site)}>{site.name}</button>
            {site.what && <small>{site.what}</small>}
          </div>
          <span>{distanceLabel(site.metres)}</span>
        </li>
      ))}
    </ul>
  );
}
