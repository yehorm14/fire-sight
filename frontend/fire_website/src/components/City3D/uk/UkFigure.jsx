import AheadFigure from './AheadFigure';
import CouncilSelect from './CouncilSelect';
import RiskKey from './RiskKey';
import { LEVELS } from './london';
import { AREA_BANDS, COUNCIL_BANDS, countLabel, levelColor, nationName } from './ukRisk';

/** What burns, in the words of the release: Scotland counts more kinds of building than the others. */
const kindOf = (uk) => uk.nation.accuracy[uk.measure].what;

/** What the colours of London's single buildings mean. */
function Levels({ nightMode }) {
  return (
    <p className="uk-levels">
      Buildings with a risk level:{' '}
      {LEVELS.map(({ level, label }) => <span key={level}><span className="city-dot" style={{ '--bar': levelColor(level, nightMode) }} />{label}</span>)}
    </p>
  );
}

/** From high over the country no council is described: what the colours say, and how to get a place's numbers. */
function WholeUk({ uk, nightMode }) {
  const what = uk.measure === 'homes' ? 'home fires' : 'fires in commercial buildings';
  return (
    <>
      <p className="city-figure" data-testid="uk-figure">
        <span>In darker councils more of the areas are {uk.ahead && 'likely to be '}in the riskiest tenth of their nation for {what}{uk.ahead && ` in ${uk.ahead.year}`}</span>
      </p>
      <RiskKey list={COUNCIL_BANDS} value={null} nightMode={nightMode} label="Colours: share of a council’s areas in the riskiest tenth" caption="of areas" />
      <div className="uk-words">
        <p>Press a council, or search for a place, to see its numbers.</p>
        <p>A rank within each nation.{uk.ahead && ' The further ahead, the rougher the guide.'} It does not say that a building will burn.</p>
      </div>
    </>
  );
}

/** The middle of the map is at sea or abroad, and there was no council before it to keep describing. */
function Nowhere({ uk, nightMode }) {
  return (
    <>
      <p className="city-figure" data-testid="uk-figure"><span>No council lies in the middle of the map.</span></p>
      <RiskKey list={uk.near ? AREA_BANDS : COUNCIL_BANDS} value={null} nightMode={nightMode} label="Colours of the risk of fire" caption={uk.near ? 'score' : 'of areas'} />
      <div className="uk-words"><p>Move the map over land, search for a place or choose a council to see its numbers.</p></div>
    </>
  );
}

/** This year's number of the council in view, or of the small area picked on the map. */
function ThisYear({ uk, nightMode }) {
  const { council, area, nation, measure, manifest, near } = uk;
  const inNation = nationName(council.nation);
  const year = manifest.forecast_year;
  const score = area?.[`${measure}_score`];
  const share = council.share[measure];
  return (
    <>
      <p className="city-figure" data-testid="uk-figure">
        {area ? <><strong>{score}</strong>{' '}<span>out of 100 in {inNation}</span></>
          : <><strong>{share}<small>%</small></strong>{' '}<span>of its areas are in the riskiest <br />tenth of {inNation}</span></>}
      </p>
      {near
        ? <RiskKey list={AREA_BANDS} value={score} nightMode={nightMode} label="Colours: risk score of an area" caption="score" />
        : <RiskKey list={COUNCIL_BANDS} value={share} nightMode={nightMode} label="Colours: share of a council’s areas in the riskiest tenth" caption="of areas" />}
      <div className="uk-words">
        {area ? (
          <p>
            <b>{area.name}</b>: {countLabel(area[`${measure}_expected`])} {kindOf(uk)} expected in {year},
            {' '}likely {area[`${measure}_low`]} to {area[`${measure}_high`]}.
          </p>
        ) : <p>{countLabel(council[`${measure}_expected`])} {kindOf(uk)} expected in {year}.{near && ' Press an area for its own number.'}</p>}
        {uk.leveled && <Levels nightMode={nightMode} />}
        <p>A rank within {inNation}, learned from {nation.rests_on}. It does not say that a building will burn.</p>
      </div>
    </>
  );
}

/**
 * The council in view, or the small area picked on the map: its number, the key, and what the number rests on. `choices`
 * stand beside the name on a phone. The name and they keep their place whatever is said under them, so that the
 * keyboard stays on a list that was just changed.
 */
export default function UkFigure({ uk, nightMode, onSelectCouncil, choices }) {
  if (!uk.councils) return uk.status !== 'error' && <p className="city-wait" role="status">Loading the UK…</p>;
  const Said = uk.whole ? WholeUk : !uk.council ? Nowhere : uk.ahead ? AheadFigure : ThisYear;
  return (
    <div className={`city-facts uk-facts${uk.council ? '' : ' uk-whole'}`}>
      <CouncilSelect councils={uk.councils} code={uk.council?.code ?? null} none={uk.whole ? 'The whole UK' : 'No council here'} onSelect={onSelectCouncil} beside={choices} />
      <Said uk={uk} nightMode={nightMode} />
    </div>
  );
}
