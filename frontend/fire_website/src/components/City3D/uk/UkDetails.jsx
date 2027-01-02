import { useEffect } from 'react';
import LayerStatus from '../LayerStatus';
import { wardFill } from '../fires/wardAppearance';
import FiresByYear from './FiresByYear';
import OutlookPanel from './OutlookPanel';
import { COUNTED } from './fires';
import { isLondon } from './london';
import { CHANCE_BANDS } from './outlook';
import { AREA_BANDS, MEASURES, RISKIEST_LISTED, bandOf, countLabel, nationName } from './ukRisk';

const DOCS = 'https://github.com/yehorm14/fire-sight/blob/main/docs/UK_RISK.md';
const percent = (share) => `${Math.round(share * 100)}%`;

function Riskiest({ uk, nightMode, onSelectArea }) {
  const { council, area, areas, measure, manifest, ahead } = uk;
  const score = (item) => (ahead ? ahead.of(item.area)?.chance ?? 0 : item[`${measure}_score`]);
  const bands = ahead ? CHANCE_BANDS : AREA_BANDS;
  const list = [...areas].sort((a, b) => score(b) - score(a) || b[`${measure}_expected`] - a[`${measure}_expected`]).slice(0, RISKIEST_LISTED);
  return (
    <table className="city-wards">
      <caption>{ahead ? `Chance to be in the riskiest tenth in ${ahead.year}` : `Score out of 100 for ${manifest.forecast_year}`}. {council.areas > list.length && `The first ${list.length} of ${council.areas} areas.`}</caption>
      <thead className="city-visually-hidden"><tr><th scope="col">Area</th><th scope="col">{ahead ? 'Chance' : 'Score'}</th></tr></thead>
      <tbody>
        {list.map((item) => (
          <tr key={item.area}>
            <th scope="row">
              <button type="button" aria-current={item.area === area?.area ? 'true' : undefined} onClick={() => onSelectArea(item)}>
                <span className="city-dot" style={{ '--bar': wardFill(bandOf(bands, score(item)).band, nightMode) }} />
                <span>{uk.wardOf(item) ?? item.name}{uk.wardOf(item) && <small>{item.name}</small>}</span>
              </button>
            </th>
            <td>{score(item)}{ahead && '%'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The menu's part away from the wards: the council's riskiest areas, and how far the scores can be trusted. */
export default function UkDetails({ uk, nightMode, onSelectArea }) {
  const { council, nation, manifest, setListed } = uk;
  /** The list is closed when it comes back, so its areas need not stay asked for. */
  useEffect(() => () => setListed(false), [setListed]);
  if (!council || !nation) return uk.councils && <p className="city-muted">Choose a council, on the map or by its name, to see its riskiest areas and the years ahead.</p>;
  return (
    <>
      <details onToggle={(event) => setListed(event.currentTarget.open)}>
        <summary>Riskiest areas in {council.name}</summary>
        <LayerStatus
          status={uk.areas ? 'ready' : uk.areasFailed ? 'error' : 'loading'} error="The areas could not load."
          onRetry={uk.retryAreas} loading="Loading the areas…"
        >
          {uk.areas && <Riskiest uk={uk} nightMode={nightMode} onSelectArea={onSelectArea} />}
        </LayerStatus>
      </details>
      <OutlookPanel uk={uk} />
      <FiresByYear uk={uk} />
      <details>
        <summary>How far to trust the scores</summary>
        <div className="uk-trust">
          <p>
            A model learns from past fires, deprivation, housing and business premises how many fires to expect in each small area in
            {' '}{manifest.forecast_year}. The score is the area’s place among all areas of {nationName(council.nation)}. It says nothing about a
            household or a single building, and nations are not compared.
          </p>
          <p>In {nationName(council.nation)} it learned from {nation.rests_on}.</p>
          <ul>
            {MEASURES.map(({ id, label }) => {
              const test = nation.accuracy[id];
              return (
                <li key={id}>
                  <b>{label}</b>, tested on {test.tested_on}: the tenth of areas ranked riskiest had {percent(test.share_of_fires_in_top_tenth_of_areas)} of
                  {' '}the {countLabel(test.fires)} {test.what}. Past fires alone found {percent(test.same_for_past_fires_alone)}.
                </li>
              );
            })}
          </ul>
          {isLondon(council.code) && (
            <p>
              In London single buildings have a level too, homes left out, because only there are fires published to the metre. Choose Commercial
              buildings and zoom in. A level is about buildings like it, and lists like this have not been shown to make inspections find more.
            </p>
          )}
          {COUNTED.includes(council.nation) && (
            <p><a href={`/predictions/?nation=${council.nation}&fires=${uk.measure}&council=${council.code}`}>How past predictions for {council.name} held up</a></p>
          )}
          <p><a href={DOCS} target="_blank" rel="noopener noreferrer">Method, limits and sources on GitHub</a></p>
        </div>
      </details>
    </>
  );
}
