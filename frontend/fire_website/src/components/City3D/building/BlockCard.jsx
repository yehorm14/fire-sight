import { useApiResource } from '../../../useApiResource';
import WhoComes from '../arrivals/WhoComes';
import { StartHere } from '../engines/EnginesCard';
import PickCard from '../PickCard';
import { NearestList } from '../sites/SiteCard';
import { nearestSites } from '../sites/sites';
import { scoreOf, signed } from '../uk/shopPoints';
import { nationName } from '../uk/ukRisk';
import { nearestHydrants, nearestWaters } from '../water/water';
import { HIGH_M, areaFires, averageBlock, buildingTitle, floorsText, metresText, usesText } from './facts';
import './building.css';

const EXTERNAL = { external: true };
const FAILED = 'Some facts about this building could not load.';

function Height({ block }) {
  if (!block.height) return 'Not on the open map';
  return (
    <>
      {metresText(block.height)}, {floorsText(block.height)}
      {block.height > HIGH_M && <small>Over {HIGH_M} m, crews cannot easily reach the top from outside.</small>}
    </>
  );
}

/** `people` is [low, high], null where nothing sure can be said, or undefined while it loads. */
function People({ people }) {
  if (people === undefined) return 'Loading…';
  if (!people) return 'No estimate for this building';
  return <>About {people[0]} to {people[1]}<small>Estimate from the 2022 census. Not a count of who is inside now.</small></>;
}

function AroundHere({ at, fires, people }) {
  const { area, council, nation, points } = at;
  const commercial = scoreOf(area, 'buildings', points);
  const average = averageBlock(people, fires);
  return (
    <>
      <h3>Fires around here</h3>
      {fires && (
        <p>
          <strong>{fires.perThousand.toFixed(1)} home fires</strong> a year for every 1,000 homes in {area.name}. That
          is {fires.comparison} {council.name}.
        </p>
      )}
      {average && (
        <p>
          An average block of this size in this area has a home fire
          {' '}<strong>{average.years === 1 ? 'about once a year' : `about once in ${average.years} years`}</strong>.
        </p>
      )}
      <p>This area&apos;s rank in {nationName(council.nation)} by how many fires are expected in it: homes {area.homes_score}, commercial buildings {commercial}, out of 100.
        {points && ` Of the ${commercial}, the model gives ${area.buildings_score} and your shop points ${signed(commercial - area.buildings_score)}.`}</p>
      <p className="city-muted">Averages for the area in {at.year}. {nationName(council.nation)}&apos;s numbers rest on {nation.rests_on}. They do not say that a building will burn.</p>
    </>
  );
}

/** `london` is `ownLevel` of useUk.js. In London only, where fires are published to the metre. */
function OwnLevel({ london: { level, manifest } }) {
  const known = manifest.levels[level];
  return (
    <>
      <h3>Risk level, if it is not a home</h3>
      {known ? (
        <p>
          <strong>{known.name[0].toUpperCase() + known.name.slice(1)}</strong>. In the years tested, about 1 in {known.one_in_this_many_has_a_fire_in_a_year} buildings
          {' '}at this level had a fire in a year.
        </p>
      ) : <p>None. It is not among the 5% of London&apos;s buildings with a raised level.</p>}
      <p className="city-muted">Learned from past fires in London. It is about buildings like this one, and says nothing about how this one is looked after.</p>
    </>
  );
}

function Sources({ block, look }) {
  return (
    <details className="city-more">
      <summary>Where these facts come from</summary>
      {block.uid ? (
        <p>
          The height is the average of the roof, measured by laser from the air in 2020 and 2021. Its highest point
          is {block.highest} m. One outline ({block.uid}) can cover a whole row of homes.
        </p>
      ) : <p>The outline and height are from OpenStreetMap, where volunteers draw them.</p>}
      <p>The floors are worked out from the height.{look.streets && ' The street is the nearest one, not the address. What is inside is what OpenStreetMap shows, so some is missing.'}
        {block.uid && ' The people are one postcode\'s census count, shared over its homes. In tests, about four in five such ranges held a postcode\'s true number.'}</p>
    </details>
  );
}

/**
 * A building pressed on the map: what it is, who may live there, and the fires of the area it stands in.
 * `look` is of building/look.js, `at` and `london` of useUk.js.
 */
export default function BlockCard({ block, look, at, london = null, sites, arrivals, water, onStartFire, onClose, onShow, onShowWater }) {
  const peopleFile = useApiResource(block.uid ? '/data/city3d/residents.json' : null, FAILED, EXTERNAL);
  const counts = useApiResource(at ? `/data/uk-risk/counts-1/${at.council.nation}/${at.council.code}.json` : null, FAILED, EXTERNAL);
  const people = peopleFile.status === 'loading' ? undefined : peopleFile.data?.[block.uid] ?? null;
  const reached = Boolean(arrivals.at(look.at));
  const stations = reached ? [] : nearestSites(sites?.data, 'fire', look.at);
  const supplies = water?.on ? [...nearestHydrants(water.hydrants, look.at, 1), ...nearestWaters(water.access, look.at, 1)] : [];
  const inside = usesText(look.uses);
  return (
    <PickCard title={buildingTitle(look)} onClose={onClose}>
      <dl className="city-building">
        <div><dt>Height</dt><dd><Height block={block} /></dd></div>
        {look.area > 0 && <div><dt>Ground area</dt><dd>{look.area.toLocaleString('en-GB')} m²</dd></div>}
        {block.uid && peopleFile.status !== 'error' && <div><dt>People living here</dt><dd><People people={people} /></dd></div>}
        {inside && <div><dt>Inside</dt><dd>{inside}</dd></div>}
      </dl>
      {stations.length > 0 && (
        <>
          <h3>Nearest fire station</h3>
          <NearestList sites={stations} onShow={onShow} />
        </>
      )}
      <WhoComes arrivals={arrivals} place={look.at} />
      <StartHere place={look.at} onStart={onStartFire} />
      {supplies.length > 0 && (
        <>
          <h3>Nearest mapped water</h3>
          <NearestList sites={supplies} onShow={onShowWater} />
        </>
      )}
      {london && <OwnLevel london={london} />}
      {at && <AroundHere at={at} fires={areaFires(at.area, at.council, counts.data)} people={people} />}
      <Sources block={block} look={look} />
    </PickCard>
  );
}
