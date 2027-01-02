import PlaceCard from '../place/PlaceCard';
import { HIGH_M, buildingTitle, floorsText, metresText, usesText } from './facts';
import { usePeople } from './people';
import './building.css';

function Height({ block }) {
  return (
    <>
      {metresText(block.height)}, {floorsText(block.height)}
      {block.height > HIGH_M && <small>Over {HIGH_M} m, crews cannot easily reach the top from outside.</small>}
    </>
  );
}

/** `people` is of usePeople in people.js. */
function People({ people, census }) {
  if (people === undefined) return 'Loading…';
  return <>About {people[0]} to {people[1]}<small>Estimate from the {census} census. Not a count of who is inside now.</small></>;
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

function Sources({ block, look, people }) {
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
        {people && ' The people are one postcode\'s census count, shared over its homes. In tests, about four in five such ranges held a postcode\'s true number.'}</p>
    </details>
  );
}

/** What is not known, in one line, and nothing where all is. */
function missingText(block, living) {
  const missing = [!block.height && 'its height', living?.people === null && 'how many people live here'].filter(Boolean);
  return missing.length ? `Not known: ${missing.join(' and ')}.` : null;
}

/** A building pressed on the map: what it is and who may live there, on the card of its place. `look` is of building/look.js, the rest goes to PlaceCard.jsx. */
export default function BlockCard({ block, look, uk, ...card }) {
  const living = usePeople(block, look, uk.at?.council.nation);
  const people = living?.people;
  const inside = usesText(look.uses);
  const missing = missingText(block, living);
  return (
    <PlaceCard
      kind="building" title={buildingTitle(look)} place={look.at} uk={uk} people={people} {...card}
      more={uk.ownLevel && <OwnLevel london={uk.ownLevel} />}
      foot={<Sources block={block} look={look} people={people} />}
    >
      <dl className="city-building">
        {block.height && <div><dt>Height</dt><dd><Height block={block} /></dd></div>}
        {look.area > 0 && <div><dt>Ground area</dt><dd>{look.area.toLocaleString('en-GB')} m²</dd></div>}
        {living && people !== null && <div><dt>People living here</dt><dd><People {...living} /></dd></div>}
        {inside && <div><dt>Inside</dt><dd>{inside}</dd></div>}
      </dl>
      {missing && <p className="city-muted">{missing}</p>}
    </PlaceCard>
  );
}
