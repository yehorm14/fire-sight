import CouncilSelect from './CouncilSelect';
import RiskKey from './RiskKey';
import { CHANCE_BANDS } from './outlook';
import { COUNCIL_BANDS, countLabel, nationName } from './ukRisk';

/** UkFigure.jsx for a year ahead: the chance of being among the riskiest, the fires to expect, and how far to trust them. */
export default function AheadFigure({ uk, nightMode, onSelectCouncil }) {
  const { council, area, nation, measure, near, ahead, outlook } = uk;
  const figures = area ? ahead.of(area.area) : ahead.council;
  const label = area ? String : countLabel;
  const lead = outlook.nations[council.nation].leads[outlook.ahead.indexOf(ahead.years)];
  return (
    <div className="city-facts uk-facts">
      <CouncilSelect councils={uk.councils} code={council.code} onSelect={onSelectCouncil} />
      <p className="city-figure" data-testid="uk-figure">
        {figures ? <strong>{figures.chance}<small>%</small></strong> : <strong aria-hidden="true">…</strong>}{' '}
        <span>{area ? 'chance to be in the riskiest' : 'of its areas likely in the riskiest'} <br />tenth of {nationName(council.nation)} in {ahead.year}</span>
      </p>
      {near
        ? <RiskKey list={CHANCE_BANDS} value={area && figures?.chance} nightMode={nightMode} label="Colours: an area’s chance to be in the riskiest tenth" caption="chance" />
        : <RiskKey list={COUNCIL_BANDS} value={figures?.chance} nightMode={nightMode} label="Colours: share of a council’s areas likely in the riskiest tenth" caption="of areas" />}
      <div className="uk-words">
        {figures ? (
          <p>
            {area && <><b>{area.name}</b>: </>}{countLabel(figures.expected)} {nation.accuracy[measure].what} expected in {ahead.year},
            {' '}likely {label(figures.low)} to {label(figures.high)}.{near && !area && ' Press an area for its own number.'}
          </p>
        ) : <p role="status">Loading the years ahead…</p>}
        <p>
          {lead > outlook.tested_to
            ? <><b>A rough guide:</b> small areas could be tested {outlook.tested_to} years ahead at most, and this is further.</>
            : 'Forecasts this far ahead were tested on past years.'}
          {' '}{area ? 'The average chance is 10%.' : 'It does not say that a building will burn.'}
        </p>
      </div>
    </div>
  );
}
