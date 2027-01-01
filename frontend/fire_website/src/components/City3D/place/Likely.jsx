import { useApiResource } from '../../../useApiResource';
import { areaFires, averageBlock } from '../building/facts';
import { wardFill } from '../fires/wardAppearance';
import LayerStatus from '../LayerStatus';
import { COUNTED } from '../uk/fires';
import { CHANCE_BANDS } from '../uk/outlook';
import { AREA_BANDS, MEASURES, bandOf, nationName } from '../uk/ukRisk';
import { rangeText, rankText, rateText, roundHundred } from './likely';

const EXTERNAL = { external: true };
const FAILED = 'The homes of this area could not load.';
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** A number with the colour that the map has for it. */
const Coloured = ({ bands, value, nightMode, children }) => (
  <><span className="city-dot" style={{ '--bar': wardFill(bandOf(bands, value).band, nightMode) }} /><strong>{children}</strong></>
);

/** What the years ahead hold for the area, where the map shows them. */
function Ahead({ uk: { at, ahead, outlook, measure }, nightMode }) {
  const figures = ahead.of(at.area.area);
  if (!figures) return null;
  const lead = outlook.nations[at.council.nation].leads[outlook.ahead.indexOf(ahead.years)];
  return (
    <div>
      <dt>In {ahead.year}, {at.nation.accuracy[measure].what}</dt>
      <dd>
        <Coloured bands={CHANCE_BANDS} value={figures.chance} nightMode={nightMode}>{figures.chance}% chance to be in the riskiest tenth of {nationName(at.council.nation)}</Coloured>
        <small>
          The average chance is 10%. {rateText(figures.expected)}, {rangeText(figures.low, figures.high)} in {ahead.year}.
          {lead > outlook.tested_to && ` A rough guide: small areas could be tested ${outlook.tested_to} years ahead at most.`}
        </small>
      </dd>
    </div>
  );
}

function Numbers({ uk, people, nightMode }) {
  const { area, council, nation, year } = uk.at;
  const counts = useApiResource(`/data/uk-risk/counts-1/${council.nation}/${council.code}.json`, FAILED, EXTERNAL);
  const fires = areaFires(area, council, counts.data);
  const average = averageBlock(people, fires);
  const residents = counts.data?.[area.area]?.[0];
  return (
    <>
      <dl className="city-building">
        {MEASURES.map(({ id }) => (
          <div key={id}>
            <dt>{capital(nation.accuracy[id].what)}</dt>
            <dd>
              <Coloured bands={AREA_BANDS} value={area[`${id}_score`]} nightMode={nightMode}>{rateText(area[`${id}_expected`])}</Coloured>
              <small>{rankText(area[`${id}_score`], council.nation)} In {year} {rangeText(area[`${id}_low`], area[`${id}_high`])}.</small>
            </dd>
          </div>
        ))}
        {uk.ahead && uk.council?.code === council.code && <Ahead uk={uk} nightMode={nightMode} />}
      </dl>
      {fires && <p>That is {fires.perThousand.toFixed(1)} home fires a year for every 1,000 homes, {fires.comparison} {council.name}.</p>}
      {average && (
        <p>
          An average block of this size in this area has a home fire
          {' '}<strong>{average.years === 1 ? 'about once a year' : `about once in ${average.years} years`}</strong>.
        </p>
      )}
      <p className="city-muted">
        For the small area around here ({area.name}{residents ? `, about ${roundHundred(residents)} people` : ''}). {nationName(council.nation)}&apos;s numbers
        {' '}rest on {nation.rests_on}. They do not say that a building will burn.
        {COUNTED.includes(council.nation) && <>{' '}<a href={`/predictions/?nation=${council.nation}&fires=${uk.measure ?? MEASURES[0].id}&council=${council.code}`}>How past predictions for {council.name} held up</a></>}
      </p>
    </>
  );
}

/** The first question, for the small area around a place. `people` is the range for a building, [low, high]. Nothing at sea and abroad. */
export default function Likely({ uk, people = null, nightMode = false }) {
  if (!uk.at && uk.atStatus === 'none') return null;
  return (
    <>
      <h3>How likely are fires here?</h3>
      {uk.at ? <Numbers uk={uk} people={people} nightMode={nightMode} />
        : <LayerStatus status={uk.atStatus} loading="Looking up the fires around here…" error="The fires around here could not load." onRetry={uk.retryAreas} />}
    </>
  );
}
