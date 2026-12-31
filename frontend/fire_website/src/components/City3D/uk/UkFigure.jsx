import AheadFigure from './AheadFigure';
import CouncilSelect from './CouncilSelect';
import RiskKey from './RiskKey';
import { LEVELS } from './london';
import { scoreOf, shopsText, signed } from './shopPoints';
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

/** The council in view, or the small area picked on the map: its number, the key, and what the number rests on. */
export default function UkFigure({ uk, nightMode, onSelectCouncil }) {
  const { council, area, nation, measure, points, manifest, near } = uk;
  if (!council || !nation) return <p className="city-wait" role="status">Loading the UK…</p>;
  if (uk.ahead) return <AheadFigure uk={uk} nightMode={nightMode} onSelectCouncil={onSelectCouncil} />;
  const inNation = nationName(council.nation);
  const year = manifest.forecast_year;
  const modelScore = area?.[`${measure}_score`];
  const score = area && scoreOf(area, measure, points);
  const pointed = near && points && measure === 'buildings';
  const share = council.share[measure];
  return (
    <div className="city-facts uk-facts">
      <CouncilSelect councils={uk.councils} code={council.code} onSelect={onSelectCouncil} />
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
        {pointed && (area
          ? <p>{score} = model {modelScore}, your shop points {signed(score - modelScore)}. {shopsText(area) ? `Here: ${shopsText(area)}.` : 'None of these shops here.'}</p>
          : <p>The colours include your shop points.</p>)}
        {uk.leveled && <Levels nightMode={nightMode} />}
        <p>{pointed ? 'The model’s score is a' : 'A'} rank within {inNation}, learned from {nation.rests_on}. It does not say that a building will burn.</p>
      </div>
    </div>
  );
}
