import { useRef } from 'react';
import WhoComes from '../arrivals/WhoComes';
import { StartHere } from '../engines/EnginesCard';
import { KINDS, nearestOf } from '../essentials/essentials';
import PickCard from '../PickCard';
import LayerStatus from '../LayerStatus';
import { NearestList } from '../sites/SiteCard';
import { kindLabel, nearestSites } from '../sites/sites';
import { nearestHydrants, nearestWaters } from '../water/water';
import Likely from './Likely';
import './place.css';

const WHAT = { building: 'Building', street: 'Street', postcode: 'Postcode', area: 'Small area' };

/** "Street in Headingley and Hyde Park, Leeds", or for a small area its code. */
function whereText(kind, at) {
  if (!at) return WHAT[kind];
  const { area, ward, council } = at;
  if (kind === 'area') return `Small area ${ward ? `${area.name} ` : ''}in ${council.name}`;
  return `${WHAT[kind]} in ${ward ?? area.name}, ${council.name}`;
}

/** The third question. Where nobody has worked out the times, the nearest station is all that is known. */
function Comes({ where, arrivals, place, sites, onShowSite, onStartFire }) {
  const isKnown = Boolean(arrivals.at(place));
  const stations = isKnown || ['loading', 'error'].includes(arrivals.status) ? [] : nearestSites(sites?.data, 'fire', place);
  return (
    <>
      <WhoComes arrivals={arrivals} place={place} where={where} />
      {stations.length > 0 && (
        <>
          <h3>Who comes to a fire {where}</h3>
          <p>There are no arrival times for this place yet. The nearest fire station, in a straight line:</p>
          <NearestList sites={stations} onShow={onShowSite} />
        </>
      )}
      <StartHere place={place} onStart={onStartFire} />
    </>
  );
}

/** The second question: the nearest of each kind, the nearest first. */
function Near({ place, sites, water, essentials, onShowSite, onShowWater, onShowEssential, onKeyPlaces }) {
  const near = [
    ...nearestSites(sites?.data, 'hospital', place).map((site) => ({ ...site, what: kindLabel('hospital'), show: onShowSite })),
    ...(essentials.on ? KINDS.flatMap(({ id, label }) => nearestOf(essentials.data, id, place, 1).map((found) => ({ ...found, kind: id, what: label, show: onShowEssential }))) : []),
    ...(water.on ? [...nearestHydrants(water.hydrants, place, 1).map((hydrant) => ({ ...hydrant, name: 'Hydrant' })), ...nearestWaters(water.access, place, 1)].map((found) => ({ ...found, show: onShowWater })) : []),
  ].sort((a, b) => a.metres - b.metres);
  const isOff = !essentials.on && !water.on;
  const heading = useRef(null);
  const isReady = isOff || !essentials.on || essentials.status === 'ready';
  if (near.length === 0 && isReady && !(isOff && onKeyPlaces)) return null;
  /** The button goes once they are on, so the keyboard moves to the head of what it brings. */
  const showKeyPlaces = () => {
    heading.current.focus();
    onKeyPlaces();
  };
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>What is near?</h3>
      {near.length > 0 && <NearestList sites={near} onShow={({ show, ...found }) => show?.(found)} />}
      {!isReady && <LayerStatus status={essentials.status} loading="Loading the key places…" error="The key places could not load." onRetry={essentials.retry} />}
      {isOff && onKeyPlaces && <p><button type="button" className="city-button" onClick={showKeyPlaces}>Show care homes, schools and water</button></p>}
    </>
  );
}

/**
 * The card of any place: what it is, and the three questions of questions.js about it. `place` is its [lon, lat] and `uk` of useUk.js,
 * whose `at` is the small area around it. What is known of a building comes as `children`, `people` and `more`. A small area has no
 * `title` of its own: it is called after its ward.
 */
export default function PlaceCard({
  kind, title, place, uk, arrivals, sites, water, essentials, nightMode, people, children, more, foot,
  onStartFire, onClose, onShowSite, onShowWater, onShowEssential, onKeyPlaces,
}) {
  const name = title ?? uk.at?.ward ?? uk.at?.area.name ?? WHAT[kind];
  const where = whereText(kind, uk.at);
  return (
    <PickCard title={name} note={where !== name && where} onClose={onClose}>
      {children}
      <Likely uk={uk} people={people} nightMode={nightMode} />
      {more}
      <Comes where={kind === 'area' ? 'in the middle of this area' : 'here'} arrivals={arrivals} place={place} sites={sites} onShowSite={onShowSite} onStartFire={onStartFire} />
      <Near place={place} sites={sites} water={water} essentials={essentials} onShowSite={onShowSite} onShowWater={onShowWater} onShowEssential={onShowEssential} onKeyPlaces={onKeyPlaces} />
      {foot}
    </PickCard>
  );
}
